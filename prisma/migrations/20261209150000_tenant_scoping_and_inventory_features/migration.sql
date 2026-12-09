-- Tenant scoping + inventory features
-- ข้อมูลเดิมทั้งหมดที่ยังไม่มี tenant จะถูกย้ายเข้า tenant รหัส DEFAULT

-- CreateEnum
CREATE TYPE "SalesOrderStatus" AS ENUM ('COMPLETED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "StockMovementType" ADD VALUE 'ADJUSTMENT';
ALTER TYPE "StockMovementType" ADD VALUE 'RETURN';

-- Default tenant (สร้างเฉพาะเมื่อยังไม่มี)
INSERT INTO "Tenant" ("id", "name", "code", "isActive", "createdAt", "updatedAt")
VALUES ('tenant_default', 'Default Organization', 'DEFAULT', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

-- DropIndex (unique ทั้งระบบ → เปลี่ยนเป็น unique ต่อ tenant)
DROP INDEX "Product_sku_key";
DROP INDEX "PurchaseOrder_orderNumber_key";
DROP INDEX "SalesOrder_orderNumber_key";
DROP INDEX "Supplier_supplierCode_key";

-- AlterTable: เพิ่มคอลัมน์ใหม่ (tenantId ของตารางใหม่เป็น nullable ก่อนเพื่อ backfill)
ALTER TABLE "Product" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "SalesOrder"
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "status" "SalesOrderStatus" NOT NULL DEFAULT 'COMPLETED',
  ADD COLUMN "tenantId" TEXT;

ALTER TABLE "PurchaseOrder" ADD COLUMN "tenantId" TEXT;

ALTER TABLE "StockMovement"
  ADD COLUMN "purchaseOrderId" TEXT,
  ADD COLUMN "tenantId" TEXT;

ALTER TABLE "AuditLog" ADD COLUMN "tenantId" TEXT;

-- Backfill: ตารางที่มี tenantId อยู่แล้วแต่เป็น NULL
UPDATE "Product"  SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "code" = 'DEFAULT') WHERE "tenantId" IS NULL;
UPDATE "Supplier" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "code" = 'DEFAULT') WHERE "tenantId" IS NULL;
UPDATE "ApiKey"   SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "code" = 'DEFAULT') WHERE "tenantId" IS NULL;

-- Backfill: ตารางที่อนุมานจากความสัมพันธ์
UPDATE "PurchaseOrder" po SET "tenantId" = s."tenantId"
  FROM "Supplier" s WHERE po."supplierId" = s."id" AND po."tenantId" IS NULL;

UPDATE "StockMovement" sm SET "tenantId" = p."tenantId"
  FROM "Product" p WHERE sm."productId" = p."id" AND sm."tenantId" IS NULL;

UPDATE "SalesOrder" so SET "tenantId" = x."tenantId"
  FROM (
    SELECT DISTINCT ON (si."orderId") si."orderId", p."tenantId"
    FROM "SalesItem" si JOIN "Product" p ON p."id" = si."productId"
    ORDER BY si."orderId"
  ) x
  WHERE so."id" = x."orderId" AND so."tenantId" IS NULL;

UPDATE "AuditLog" al SET "tenantId" = k."tenantId"
  FROM "ApiKey" k WHERE al."apiKeyId" = k."id" AND al."tenantId" IS NULL;

-- ที่เหลือ (ไม่มีความสัมพันธ์ให้อนุมาน) → DEFAULT
UPDATE "PurchaseOrder" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "code" = 'DEFAULT') WHERE "tenantId" IS NULL;
UPDATE "StockMovement" SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "code" = 'DEFAULT') WHERE "tenantId" IS NULL;
UPDATE "SalesOrder"    SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "code" = 'DEFAULT') WHERE "tenantId" IS NULL;
UPDATE "AuditLog"      SET "tenantId" = (SELECT "id" FROM "Tenant" WHERE "code" = 'DEFAULT') WHERE "tenantId" IS NULL;

-- บังคับ NOT NULL
ALTER TABLE "ApiKey"        ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Product"       ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "Supplier"      ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "SalesOrder"    ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "PurchaseOrder" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "StockMovement" ALTER COLUMN "tenantId" SET NOT NULL;
ALTER TABLE "AuditLog"      ALTER COLUMN "tenantId" SET NOT NULL;

-- CreateTable
CREATE TABLE "DocumentCounter" (
    "tenantId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DocumentCounter_pkey" PRIMARY KEY ("tenantId","key")
);

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_createdAt_idx" ON "AuditLog"("tenantId", "createdAt");
CREATE UNIQUE INDEX "Product_tenantId_sku_key" ON "Product"("tenantId", "sku");
CREATE INDEX "PurchaseOrder_tenantId_status_idx" ON "PurchaseOrder"("tenantId", "status");
CREATE INDEX "PurchaseOrder_tenantId_createdAt_idx" ON "PurchaseOrder"("tenantId", "createdAt");
CREATE UNIQUE INDEX "PurchaseOrder_tenantId_orderNumber_key" ON "PurchaseOrder"("tenantId", "orderNumber");
CREATE INDEX "PurchaseOrderItem_purchaseOrderId_idx" ON "PurchaseOrderItem"("purchaseOrderId");
CREATE INDEX "PurchaseOrderItem_productId_idx" ON "PurchaseOrderItem"("productId");
CREATE INDEX "SalesOrder_tenantId_createdAt_idx" ON "SalesOrder"("tenantId", "createdAt");
CREATE UNIQUE INDEX "SalesOrder_tenantId_orderNumber_key" ON "SalesOrder"("tenantId", "orderNumber");
CREATE INDEX "StockMovement_purchaseOrderId_idx" ON "StockMovement"("purchaseOrderId");
CREATE INDEX "StockMovement_tenantId_createdAt_idx" ON "StockMovement"("tenantId", "createdAt");
CREATE UNIQUE INDEX "Supplier_tenantId_supplierCode_key" ON "Supplier"("tenantId", "supplierCode");

-- AddForeignKey
ALTER TABLE "DocumentCounter" ADD CONSTRAINT "DocumentCounter_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SalesOrder" ADD CONSTRAINT "SalesOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

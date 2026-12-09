import { randomBytes } from "node:crypto";
import "dotenv/config";
import prisma from "../lib/prisma";
import { hashApiKey } from "../lib/auth/api-key";

/**
 * สร้าง API key
 *   npm run key:create -- <name> <scopes,comma,separated> <expiresInDays> <tenantCode>
 * ตัวอย่าง:
 *   npm run key:create -- shop-client "products:read,sales:write" 90 DEFAULT
 */
async function main() {
  const name = process.argv[2] ?? "local-test-client";

  // key จริงจะแสดงใน terminal ครั้งเดียว
  const rawKey = `erp_dev_${randomBytes(32).toString("hex")}`;

  // บันทึกเฉพาะ hash ลงฐานข้อมูล
  const keyHash = hashApiKey(rawKey);

  const scopesArg = process.argv[3] ?? "products:read";
  const scopes = [
    ...new Set(
      scopesArg
        .split(",")
        .map((scope) => scope.trim())
        .filter(Boolean),
    ),
  ];

  const expiresInDays = Number(process.argv[4] ?? 90);

  if (!Number.isInteger(expiresInDays) || expiresInDays < 1) {
    throw new Error("Expiration days must be a positive integer");
  }

  const tenantCode = (process.argv[5] ?? "DEFAULT").trim().toUpperCase();
  const tenant = await prisma.tenant.findUnique({
    where: { code: tenantCode },
  });

  if (!tenant) {
    throw new Error(
      `Tenant "${tenantCode}" not found. Create it first: npm run tenant:create -- ${tenantCode}`,
    );
  }

  if (!tenant.isActive) {
    throw new Error(`Tenant "${tenantCode}" is inactive`);
  }

  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

  const createdKey = await prisma.$transaction(async (tx) => {
    const apiKey = await tx.apiKey.create({
      data: {
        tenantId: tenant.id,
        name,
        keyPrefix: rawKey.slice(0, 16),
        keyHash,
        scopes,
        expiresAt,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId: tenant.id,
        apiKeyId: null,
        clientName: "local-admin-script",
        action: "API_KEY_CREATED",
        resourceType: "ApiKey",
        resourceId: apiKey.id,
        method: "SCRIPT",
        path: "scripts/create-api-key.ts",
        statusCode: 201,
      },
    });

    return apiKey;
  });
  console.log(`API key record ID: ${createdKey.id}`);
  console.log(`Tenant: ${tenant.code}`);

  console.log(
    "API key created. Copy it now; it will not be stored in plain text:",
  );
  console.log(rawKey);
}

main()
  .catch((error) => {
    console.error("Failed to create API key:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

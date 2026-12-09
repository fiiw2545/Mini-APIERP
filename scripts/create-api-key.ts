import "dotenv/config";
import prisma from "../lib/prisma";
import { createApiKey, DEFAULT_KEY_DAYS } from "../lib/auth/key-service";

/**
 * สร้าง API key
 *   npm run key:create -- <name> <scopes,comma,separated> <expiresInDays> <tenantCode>
 * ตัวอย่าง:
 *   npm run key:create -- shop-client "products:read,sales:write" 90 DEFAULT
 */
async function main() {
  const name = process.argv[2] ?? "local-test-client";
  const scopes = (process.argv[3] ?? "products:read").split(",");
  const expiresInDays = Number(process.argv[4] ?? DEFAULT_KEY_DAYS);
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

  const { apiKey, rawKey } = await prisma.$transaction((tx) =>
    createApiKey(tx, {
      tenantId: tenant.id,
      name,
      scopes,
      expiresInDays,
      actor: {
        clientName: "local-admin-script",
        method: "SCRIPT",
        path: "scripts/create-api-key.ts",
      },
    }),
  );

  console.log(`API key record ID: ${apiKey.id}`);
  console.log(`Tenant: ${tenant.code}`);
  console.log(
    "API key created. Copy it now; it will not be stored in plain text:",
  );
  console.log(rawKey);
}

main()
  .catch((error) => {
    console.error("Failed to create API key:", error.message ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

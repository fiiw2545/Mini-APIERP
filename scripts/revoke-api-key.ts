import "dotenv/config";
import prisma from "../lib/prisma";
import { revokeApiKey } from "../lib/auth/key-service";

async function main() {
  const apiKeyId = process.argv[2]?.trim();

  if (!apiKeyId) {
    throw new Error(
      'กรุณาระบุ ApiKey.id เช่น npx tsx scripts/revoke-api-key.ts "cm..."',
    );
  }

  const existing = await prisma.apiKey.findUnique({
    where: { id: apiKeyId },
    select: { id: true, name: true, isActive: true, tenantId: true },
  });

  if (!existing) {
    throw new Error(`ไม่พบ API key: ${apiKeyId}`);
  }

  if (!existing.isActive) {
    console.log(`API key "${existing.name}" ถูกปิดใช้งานอยู่แล้ว`);
    return;
  }

  await prisma.$transaction((tx) =>
    revokeApiKey(tx, {
      tenantId: existing.tenantId,
      keyId: existing.id,
      actor: {
        clientName: "local-admin-script",
        method: "SCRIPT",
        path: "scripts/revoke-api-key.ts",
      },
    }),
  );

  console.log(`ปิด API key "${existing.name}" เรียบร้อย`);
  console.log(`ID: ${existing.id}`);
  console.log("isActive: false");
}


main()
  .catch((error) => {
    console.error("ปิด API key ไม่สำเร็จ:", error.message ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

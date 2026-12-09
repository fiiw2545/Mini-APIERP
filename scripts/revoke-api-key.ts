import "dotenv/config";
import prisma from "../lib/prisma";

async function main() {
  const apiKeyId = process.argv[2]?.trim();

  if (!apiKeyId) {
    throw new Error(
      'กรุณาระบุ ApiKey.id เช่น npx tsx scripts/revoke-api-key.ts "cm..."',
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const apiKey = await tx.apiKey.findUnique({
      where: { id: apiKeyId },
      select: {
        id: true,
        name: true,
        isActive: true,
        tenantId: true,
      },
    });

    if (!apiKey) {
      throw new Error(`ไม่พบ API key: ${apiKeyId}`);
    }

    if (!apiKey.isActive) {
      return { apiKey, alreadyRevoked: true };
    }

    const updatedKey = await tx.apiKey.update({
      where: { id: apiKey.id },
      data: { isActive: false },
      select: {
        id: true,
        name: true,
        isActive: true,
      },
    });

    await tx.auditLog.create({
      data: {
        tenantId: apiKey.tenantId,
        apiKeyId: null,
        clientName: "local-admin-script",
        action: "API_KEY_REVOKED",
        resourceType: "ApiKey",
        resourceId: apiKey.id,
        method: "SCRIPT",
        path: "scripts/revoke-api-key.ts",
        statusCode: 200,
      },
    });

    return { apiKey: updatedKey, alreadyRevoked: false };
  });

  if (result.alreadyRevoked) {
    console.log(`API key "${result.apiKey.name}" ถูกปิดใช้งานอยู่แล้ว`);
    return;
  }

  console.log(`ปิด API key "${result.apiKey.name}" เรียบร้อย`);
  console.log(`ID: ${result.apiKey.id}`);
  console.log(`isActive: ${result.apiKey.isActive}`);
}

main()
  .catch((error) => {
    console.error("ปิด API key ไม่สำเร็จ:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

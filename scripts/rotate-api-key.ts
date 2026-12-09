import "dotenv/config";
import prisma from "../lib/prisma";
import { DEFAULT_GRACE_HOURS, rotateApiKey } from "../lib/auth/key-service";

/**
 * หมุน API key: สร้าง key ใหม่ (ชื่อ/scope เดิม) และลดอายุ key เก่าเหลือ grace
 *   npm run key:rotate -- <apiKeyId> [graceHours=24]
 */
async function main() {
  const keyId = process.argv[2]?.trim();
  const graceHours = Number(process.argv[3] ?? DEFAULT_GRACE_HOURS);

  if (!keyId) {
    throw new Error("กรุณาระบุ ApiKey.id เช่น npm run key:rotate -- cm... 24");
  }

  const existing = await prisma.apiKey.findUnique({
    where: { id: keyId },
    select: { tenantId: true },
  });

  if (!existing) {
    throw new Error(`ไม่พบ API key: ${keyId}`);
  }

  const { apiKey, rawKey } = await prisma.$transaction((tx) =>
    rotateApiKey(tx, {
      tenantId: existing.tenantId,
      keyId,
      graceHours,
      actor: {
        clientName: "local-admin-script",
        method: "SCRIPT",
        path: "scripts/rotate-api-key.ts",
      },
    }),
  );

  console.log(`Key เก่า ${keyId} ใช้ได้อีก ${graceHours} ชั่วโมง`);
  console.log(`API key ใหม่ ID: ${apiKey.id}`);
  console.log("คัดลอกเดี๋ยวนี้ จะไม่แสดงอีก:");
  console.log(rawKey);
}

main()
  .catch((error) => {
    console.error("หมุน API key ไม่สำเร็จ:", error.message ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

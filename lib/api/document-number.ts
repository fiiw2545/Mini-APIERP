import type { Prisma } from "@/app/generated/prisma/client";

export type DocumentPrefix = "SO" | "PO";

/**
 * ออกเลขเอกสารที่อ่านง่ายและเรียงต่อเนื่องต่อ tenant ต่อเดือน เช่น SO-202612-0001
 *
 * ต้องเรียกภายใน transaction เดียวกับการสร้างเอกสาร: upsert จะล็อกแถวตัวนับไว้จนกว่า
 * transaction จบ จึงไม่มีเลขซ้ำแม้มีหลาย request พร้อมกัน และถ้า transaction ล้มเหลว
 * เลขจะถูก rollback ไปด้วย (ไม่มีเลขขาดช่วง)
 */
export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  tenantId: string,
  prefix: DocumentPrefix,
  now = new Date(),
): Promise<string> {
  const period = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const key = `${prefix}-${period}`;

  const counter = await tx.documentCounter.upsert({
    where: { tenantId_key: { tenantId, key } },
    create: { tenantId, key, lastValue: 1 },
    update: { lastValue: { increment: 1 } },
  });

  return `${key}-${String(counter.lastValue).padStart(4, "0")}`;
}

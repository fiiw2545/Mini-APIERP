import type { Prisma } from "@/app/generated/prisma/client";

/**
 * ซิงก์ alert สต็อกต่ำของสินค้าที่เพิ่งมีสต็อกเปลี่ยน (เรียกท้าย transaction เดียวกับการเปลี่ยนสต็อก)
 * - reorderLevel > 0 (0 = ไม่ได้ตั้งระดับ) และสต็อก <= reorderLevel และสินค้ายังใช้งาน: เปิด alert ถ้ายังไม่มีอันที่เปิดค้างอยู่
 * - สต็อก > reorderLevel (หรือสินค้าปิดใช้งาน): ปิด alert ที่เปิดค้างอัตโนมัติ
 *
 * การกันซ้ำเมื่อมีหลาย request พร้อมกันอาศัย partial unique index
 * "LowStockAlert_open_product_key" + skipDuplicates (ON CONFLICT DO NOTHING)
 */
export async function syncLowStockAlerts(
  tx: Prisma.TransactionClient,
  tenantId: string,
  productIds: string[],
) {
  if (productIds.length === 0) return;

  const products = await tx.product.findMany({
    where: { tenantId, id: { in: [...new Set(productIds)] } },
    select: {
      id: true,
      stock: true,
      reorderLevel: true,
      isActive: true,
    },
  });

  const isLow = (p: (typeof products)[number]) =>
    p.isActive && p.reorderLevel > 0 && p.stock <= p.reorderLevel;
  const low = products.filter(isLow);
  const recovered = products.filter((p) => !isLow(p));

  if (recovered.length > 0) {
    await tx.lowStockAlert.updateMany({
      where: {
        tenantId,
        productId: { in: recovered.map((p) => p.id) },
        acknowledgedAt: null,
      },
      data: { acknowledgedAt: new Date() },
    });
  }

  if (low.length > 0) {
    await tx.lowStockAlert.createMany({
      data: low.map((p) => ({
        tenantId,
        productId: p.id,
        stock: p.stock,
        reorderLevel: p.reorderLevel,
      })),
      skipDuplicates: true,
    });
  }
}

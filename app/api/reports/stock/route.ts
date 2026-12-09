import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";

/** รายงานสต็อกของสินค้าที่ยังเปิดใช้งาน: ให้ฐานข้อมูลรวมยอดและกรองของใกล้หมดเอง */
export const GET = withAuth(
  { scope: "reports:read", errorMessage: "Failed to fetch stock report" },
  async (_request, auth) => {
    const where = { tenantId: auth.tenantId, isActive: true };

    const [totals, lowStock] = await Promise.all([
      prisma.product.aggregate({
        where,
        _count: { _all: true },
        _sum: { stock: true },
      }),
      prisma.product.findMany({
        where: {
          ...where,
          stock: { lte: prisma.product.fields.reorderLevel },
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          sku: true,
          name: true,
          stock: true,
          reorderLevel: true,
        },
      }),
    ]);

    return Response.json({
      data: {
        productCount: totals._count._all,
        totalUnits: totals._sum.stock ?? 0,
        lowStockCount: lowStock.length,
        lowStock,
      },
    });
  },
);

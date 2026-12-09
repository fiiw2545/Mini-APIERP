import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";

/** รับทราบ alert (ปิดรายการ) ถ้าสินค้ายังต่ำกว่าระดับอยู่ alert ใหม่จะเกิดเมื่อสต็อกเปลี่ยนครั้งถัดไป */
export const POST = withAuth<{ id: string }>(
  { scope: "alerts:write", errorMessage: "Failed to acknowledge alert" },
  async (_request, auth, { params }) => {
    const { id } = await params;

    const result = await prisma.lowStockAlert.updateMany({
      where: { id, tenantId: auth.tenantId, acknowledgedAt: null },
      data: { acknowledgedAt: new Date() },
    });

    if (result.count !== 1) {
      const existing = await prisma.lowStockAlert.findFirst({
        where: { id, tenantId: auth.tenantId },
        select: { id: true },
      });

      throw existing
        ? new ApiError(409, "Alert is already acknowledged")
        : new ApiError(404, "Alert not found");
    }

    const alert = await prisma.lowStockAlert.findUniqueOrThrow({
      where: { id },
    });

    return Response.json({ data: alert });
  },
);

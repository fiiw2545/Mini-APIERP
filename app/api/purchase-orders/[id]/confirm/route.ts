import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { purchaseOrderInclude } from "@/lib/api/includes";
import { appendNote } from "@/lib/api/notes";

export const POST = withAuth<{ id: string }>(
  {
    scope: "purchase-orders:confirm",
    errorMessage: "Failed to confirm purchase order",
  },
  async (request, auth, { params }) => {
    const { id } = await params;

    const order = await prisma.$transaction(async (tx) => {
      // เปลี่ยนสถานะแบบมีเงื่อนไข: สำเร็จเฉพาะเมื่อยังเป็น DRAFT อยู่จริง
      const result = await tx.purchaseOrder.updateMany({
        where: { id, tenantId: auth.tenantId, status: "DRAFT" },
        data: { status: "ORDERED" },
      });

      if (result.count !== 1) {
        const exists = await tx.purchaseOrder.findFirst({
          where: { id, tenantId: auth.tenantId },
          select: { id: true },
        });

        throw exists
          ? new ApiError(409, "Only draft purchase orders can be confirmed")
          : new ApiError(404, "Purchase order not found");
      }

      const updatedOrder = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: purchaseOrderInclude,
      });

      const logged = await tx.purchaseOrder.update({
        where: { id },
        data: {
          note: appendNote(
            updatedOrder.note,
            auth.clientName,
            "ยืนยันใบสั่งซื้อ (DRAFT → ORDERED)",
          ),
        },
        include: purchaseOrderInclude,
      });

      await writeAuditLog(tx, auth, request, {
        action: "PURCHASE_ORDER_CONFIRMED",
        resourceType: "PurchaseOrder",
        resourceId: updatedOrder.id,
        statusCode: 200,
      });

      return logged;
    });

    return Response.json({ data: order });
  },
);

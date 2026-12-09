import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { purchaseOrderInclude } from "@/lib/api/includes";
import { appendNote } from "@/lib/api/notes";

/**
 * ยกเลิกใบสั่งซื้อที่ยังไม่มีการรับของ (DRAFT หรือ ORDERED)
 * ใบที่รับของบางส่วนแล้วต้องไม่ถูกยกเลิก เพราะสต็อกเข้าคลังไปแล้ว
 */
export const POST = withAuth<{ id: string }>(
  {
    scope: "purchase-orders:cancel",
    errorMessage: "Failed to cancel purchase order",
  },
  async (request, auth, { params }) => {
    const { id } = await params;

    const order = await prisma.$transaction(async (tx) => {
      const result = await tx.purchaseOrder.updateMany({
        where: {
          id,
          tenantId: auth.tenantId,
          status: { in: ["DRAFT", "ORDERED"] },
        },
        data: { status: "CANCELLED" },
      });

      if (result.count !== 1) {
        const existing = await tx.purchaseOrder.findFirst({
          where: { id, tenantId: auth.tenantId },
          select: { status: true },
        });

        throw existing
          ? new ApiError(
              409,
              `Purchase order with status ${existing.status} cannot be cancelled`,
            )
          : new ApiError(404, "Purchase order not found");
      }

      const cancelled = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: purchaseOrderInclude,
      });

      const logged = await tx.purchaseOrder.update({
        where: { id },
        data: {
          note: appendNote(
            cancelled.note,
            auth.clientName,
            "ยกเลิกใบสั่งซื้อ (ยังไม่มีการรับของ)",
          ),
        },
        include: purchaseOrderInclude,
      });

      await writeAuditLog(tx, auth, request, {
        action: "PURCHASE_ORDER_CANCELLED",
        resourceType: "PurchaseOrder",
        resourceId: id,
        statusCode: 200,
      });

      return logged;
    });

    return Response.json({ data: order });
  },
);

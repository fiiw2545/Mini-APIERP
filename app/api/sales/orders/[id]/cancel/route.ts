import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { syncLowStockAlerts } from "@/lib/api/low-stock";
import { salesOrderInclude } from "@/lib/api/includes";
import { appendNote } from "@/lib/api/notes";
import { isOptionalString, parseOptionalJsonBody } from "@/lib/api/request";

/**
 * ยกเลิกใบขายทั้งใบ: เปลี่ยนสถานะเป็น CANCELLED, คืนสต็อกทุกรายการ
 * และบันทึก StockMovement ประเภท RETURN (body ไม่บังคับ: { "reason": "..." })
 */
export const POST = withAuth<{ id: string }>(
  {
    scope: "sales:cancel",
    errorMessage: "Failed to cancel sales order",
  },
  async (request, auth, { params }) => {
    const { id } = await params;
    const { reason } = await parseOptionalJsonBody(request);

    if (!isOptionalString(reason)) {
      throw new ApiError(400, "reason must be a string");
    }

    const order = await prisma.$transaction(async (tx) => {
      // เปลี่ยนสถานะแบบมีเงื่อนไข: ยกเลิกซ้ำพร้อมกันได้แค่ครั้งเดียว (คืนสต็อกครั้งเดียว)
      const result = await tx.salesOrder.updateMany({
        where: { id, tenantId: auth.tenantId, status: "COMPLETED" },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });

      if (result.count !== 1) {
        const existing = await tx.salesOrder.findFirst({
          where: { id, tenantId: auth.tenantId },
          select: { id: true },
        });

        throw existing
          ? new ApiError(409, "Sales order is already cancelled")
          : new ApiError(404, "Sales order not found");
      }

      const cancelled = await tx.salesOrder.findUniqueOrThrow({
        where: { id },
        include: salesOrderInclude,
      });

      const note = [
        `Cancel ${cancelled.orderNumber}`,
        typeof reason === "string" && reason.trim() ? reason.trim() : null,
      ]
        .filter(Boolean)
        .join(" - ");

      // คืนสต็อกตามลำดับ productId เดียวกับตอนขาย เพื่อไม่ให้เกิด deadlock
      const items = [...cancelled.items].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      );

      for (const item of items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: auth.tenantId,
            productId: item.productId,
            type: "RETURN",
            quantity: item.quantity,
            note,
            salesOrderId: id,
          },
        });
      }

      const logged = await tx.salesOrder.update({
        where: { id },
        data: {
          note: appendNote(
            cancelled.note,
            auth.clientName,
            `ยกเลิกใบขาย คืนสต็อก ${items.length} รายการ` +
              (typeof reason === "string" && reason.trim()
                ? ` (เหตุผล: ${reason.trim()})`
                : ""),
          ),
        },
        include: salesOrderInclude,
      });

      await syncLowStockAlerts(tx, auth.tenantId, items.map((item) => item.productId));
      await writeAuditLog(tx, auth, request, {
        action: "SALES_ORDER_CANCELLED",
        resourceType: "SalesOrder",
        resourceId: id,
        statusCode: 200,
      });

      return logged;
    });

    return Response.json({ data: order });
  },
);

import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { syncLowStockAlerts } from "@/lib/api/low-stock";
import { purchaseOrderInclude } from "@/lib/api/includes";
import { appendNote } from "@/lib/api/notes";
import {
  isNonEmptyString,
  isOptionalString,
  isPositiveInt,
  parseJsonBody,
} from "@/lib/api/request";

export const POST = withAuth<{ id: string }>(
  { scope: "receipts:write", errorMessage: "Failed to receive purchase order" },
  async (request, auth, { params }) => {
    const { id } = await params;
    const { items, note } = await parseJsonBody(request);

    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      !isOptionalString(note) ||
      !items.every(
        (item) =>
          typeof item === "object" &&
          item !== null &&
          !Array.isArray(item) &&
          isNonEmptyString(item.purchaseOrderItemId) &&
          isPositiveInt(item.quantity),
      )
    ) {
      throw new ApiError(400, "Invalid receipt data");
    }

    const receiptItems = (
      items as Array<{ purchaseOrderItemId: string; quantity: number }>
    ).map((item) => ({
      purchaseOrderItemId: item.purchaseOrderItemId.trim(),
      quantity: item.quantity,
    }));

    if (
      new Set(receiptItems.map((item) => item.purchaseOrderItemId)).size !==
      receiptItems.length
    ) {
      throw new ApiError(400, "Each purchase order item can appear only once");
    }

    const result = await prisma.$transaction(async (tx) => {
      // ล็อกแถวใบสั่งซื้อไว้ก่อน (SELECT ... FOR UPDATE) เพื่อให้การรับของ
      // ของ PO เดียวกันทำทีละ request → ไม่รับเกินจำนวน และคำนวณสถานะถูกต้อง
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "PurchaseOrder"
        WHERE "id" = ${id} AND "tenantId" = ${auth.tenantId}
        FOR UPDATE
      `;

      if (locked.length === 0) {
        throw new ApiError(404, "Purchase order not found");
      }

      // อ่านหลังได้ล็อกแล้ว จึงเห็นข้อมูลล่าสุดที่ commit แล้วเสมอ
      const order = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });

      if (order.status !== "ORDERED" && order.status !== "PARTIALLY_RECEIVED") {
        throw new ApiError(409, "Purchase order is not available for receiving");
      }

      const orderItemById = new Map(order.items.map((item) => [item.id, item]));

      for (const received of receiptItems) {
        const orderItem = orderItemById.get(received.purchaseOrderItemId);

        if (!orderItem) {
          throw new ApiError(404, "Purchase order item not found");
        }

        if (orderItem.receivedQuantity + received.quantity > orderItem.quantity) {
          throw new ApiError(
            409,
            "Received quantity cannot exceed ordered quantity",
          );
        }
      }

      const movementNote = [
        `รับจากใบสั่งซื้อ ${order.orderNumber}`,
        typeof note === "string" && note.trim() ? note.trim() : null,
      ]
        .filter(Boolean)
        .join(" - ");

      const movements = [];

      for (const received of receiptItems) {
        const orderItem = orderItemById.get(received.purchaseOrderItemId)!;

        // กันซ้ำอีกชั้น: increment เฉพาะเมื่อยังไม่เกินจำนวนที่สั่ง
        const itemUpdate = await tx.purchaseOrderItem.updateMany({
          where: {
            id: orderItem.id,
            purchaseOrderId: id,
            receivedQuantity: { lte: orderItem.quantity - received.quantity },
          },
          data: { receivedQuantity: { increment: received.quantity } },
        });

        if (itemUpdate.count !== 1) {
          throw new ApiError(
            409,
            "Received quantity cannot exceed ordered quantity",
          );
        }

        await tx.product.update({
          where: { id: orderItem.productId },
          data: { stock: { increment: received.quantity } },
        });

        const movement = await tx.stockMovement.create({
          data: {
            tenantId: auth.tenantId,
            productId: orderItem.productId,
            type: "RECEIPT",
            quantity: received.quantity,
            note: movementNote,
            purchaseOrderId: id,
          },
        });

        movements.push(movement);
      }

      // คำนวณสถานะจากข้อมูลจริงในฐานข้อมูลหลังอัปเดต
      const remaining = await tx.purchaseOrderItem.findMany({
        where: { purchaseOrderId: id },
        select: { quantity: true, receivedQuantity: true },
      });
      const allReceived = remaining.every(
        (item) => item.receivedQuantity >= item.quantity,
      );

      const receivedTotal = receiptItems.reduce(
        (sum, item) => sum + item.quantity,
        0,
      );
      const updatedOrder = await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: allReceived ? "RECEIVED" : "PARTIALLY_RECEIVED",
          note: appendNote(
            order.note,
            auth.clientName,
            `รับของ ${receiptItems.length} รายการ รวม ${receivedTotal} ชิ้น เข้าสต็อก → ${
              allReceived ? "RECEIVED (รับครบ)" : "PARTIALLY_RECEIVED"
            }` +
              (typeof note === "string" && note.trim()
                ? ` (${note.trim()})`
                : ""),
          ),
        },
        include: purchaseOrderInclude,
      });

      await syncLowStockAlerts(tx, auth.tenantId, movements.map((m) => m.productId));
      await writeAuditLog(tx, auth, request, {
        action: allReceived
          ? "PURCHASE_ORDER_RECEIVED"
          : "PURCHASE_ORDER_PARTIALLY_RECEIVED",
        resourceType: "PurchaseOrder",
        resourceId: updatedOrder.id,
        statusCode: 201,
      });

      return { purchaseOrder: updatedOrder, movements };
    });

    return Response.json({ data: result }, { status: 201 });
  },
);

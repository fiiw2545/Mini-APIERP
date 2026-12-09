import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { purchaseOrderInclude } from "@/lib/api/includes";
import { appendNote } from "@/lib/api/notes";
import {
  assertProductsUsable,
  parsePurchaseItems,
  requireActiveSupplier,
} from "@/lib/api/purchase-orders";
import {
  isNonEmptyString,
  isOptionalString,
  parseJsonBody,
  toNullableTrimmed,
} from "@/lib/api/request";

export const GET = withAuth<{ id: string }>(
  {
    scope: "purchase-orders:read",
    errorMessage: "Failed to fetch purchase order",
  },
  async (_request, auth, { params }) => {
    const { id } = await params;

    const order = await prisma.purchaseOrder.findFirst({
      where: { id, tenantId: auth.tenantId },
      include: purchaseOrderInclude,
    });

    if (!order) {
      throw new ApiError(404, "Purchase order not found");
    }

    return Response.json({ data: order });
  },
);

/**
 * แก้ไขใบสั่งซื้อที่ยังเป็น DRAFT เท่านั้น: supplierId, note และ items (ส่งมาแล้วจะแทนที่ทั้งชุด)
 */
export const PATCH = withAuth<{ id: string }>(
  {
    scope: "purchase-orders:write",
    errorMessage: "Failed to update purchase order",
  },
  async (request, auth, { params }) => {
    const { id } = await params;
    const body = await parseJsonBody(request);

    const hasSupplier = "supplierId" in body;
    const hasNote = "note" in body;
    const hasItems = "items" in body;

    if (!hasSupplier && !hasNote && !hasItems) {
      throw new ApiError(
        400,
        "Provide at least one of: supplierId, note, items",
      );
    }

    if (
      (hasSupplier && !isNonEmptyString(body.supplierId)) ||
      (hasNote && !isOptionalString(body.note))
    ) {
      throw new ApiError(400, "Invalid purchase order");
    }

    const parsed = hasItems ? parsePurchaseItems(body.items) : null;

    const order = await prisma.$transaction(async (tx) => {
      // "ล็อก" ใบสั่งซื้อด้วยการอัปเดตแบบมีเงื่อนไข: สำเร็จเฉพาะเมื่อยังเป็น DRAFT
      // และกัน confirm/cancel/แก้ไข ที่เข้ามาพร้อมกันจนกว่า transaction นี้จบ
      const locked = await tx.purchaseOrder.updateMany({
        where: { id, tenantId: auth.tenantId, status: "DRAFT" },
        data: { updatedAt: new Date() },
      });

      if (locked.count !== 1) {
        const exists = await tx.purchaseOrder.findFirst({
          where: { id, tenantId: auth.tenantId },
          select: { id: true },
        });

        throw exists
          ? new ApiError(409, "Only draft purchase orders can be edited")
          : new ApiError(404, "Purchase order not found");
      }

      const data: Prisma.PurchaseOrderUncheckedUpdateInput = {};

      if (hasSupplier) {
        const supplier = await requireActiveSupplier(
          tx,
          auth.tenantId,
          (body.supplierId as string).trim(),
        );
        data.supplierId = supplier.id;
      }

      // note เป็นบันทึกประวัติ: ไม่เขียนทับ แต่ต่อท้ายว่าแก้อะไรไป (ข้อความ note ใหม่ถ้ามี)
      const current = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        select: { note: true },
      });
      const changes = [
        hasSupplier ? "เปลี่ยนผู้ขาย" : null,
        parsed ? `แก้รายการสินค้า (${parsed.items.length} รายการ)` : null,
        hasNote
          ? toNullableTrimmed(body.note)
            ? `หมายเหตุ: ${toNullableTrimmed(body.note)}`
            : "ล้างหมายเหตุ"
          : null,
      ].filter(Boolean);

      data.note = appendNote(
        current.note,
        auth.clientName,
        `แก้ไขใบสั่งซื้อ: ${changes.join(", ")}`,
      );

      if (parsed) {
        await assertProductsUsable(
          tx,
          auth.tenantId,
          parsed.items.map((item) => item.productId),
        );

        await tx.purchaseOrderItem.deleteMany({
          where: { purchaseOrderId: id },
        });
        await tx.purchaseOrderItem.createMany({
          data: parsed.items.map((item) => ({ ...item, purchaseOrderId: id })),
        });
        data.total = parsed.total;
      }

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data,
        include: purchaseOrderInclude,
      });

      await writeAuditLog(tx, auth, request, {
        action: "PURCHASE_ORDER_UPDATED",
        resourceType: "PurchaseOrder",
        resourceId: id,
        statusCode: 200,
      });

      return updated;
    });

    return Response.json({ data: order });
  },
);
